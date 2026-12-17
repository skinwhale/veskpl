#!/bin/sh
# E12-05: admit only Cloudflare to the published web ports, at the host
# firewall. Caddy already answers a non-Cloudflare peer with 403 (E12-01);
# this drops the connection before it reaches Caddy, so a direct attempt gets
# no answer and no certificate. The ranges are read from the Caddyfile, which
# stays the one list to update when Cloudflare publishes a change.
#
# Docker publishes ports through its own NAT rules, which bypass the INPUT
# chain, so the filter sits in DOCKER-USER and matches the port the client
# dialled (before Docker's DNAT). Only traffic arriving on the
# default-route interface is filtered; container-to-container traffic is not.
# Safe to run again: it rebuilds its own chain and adds each jump once.
set -eu

script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
caddyfile=${ORIGIN_FIREWALL_CADDYFILE:-$script_dir/../compose/Caddyfile}
chain=VELSKINS-ORIGIN

ranges=$(sed -n 's/^[[:space:]]*@not_cloudflare not remote_ip //p' "$caddyfile")
if [ -z "$ranges" ]; then
	echo "origin-firewall: no Cloudflare ranges found in $caddyfile" >&2
	exit 1
fi

interface=${ORIGIN_FIREWALL_INTERFACE:-$(ip -o route show default |
	awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')}
if [ -z "$interface" ]; then
	echo 'origin-firewall: no default-route interface' >&2
	exit 1
fi

apply() {
	tool=$1
	family=$2
	if ! "$tool" -n -L DOCKER-USER >/dev/null 2>&1; then
		if [ "$family" = ipv4 ]; then
			echo "origin-firewall: $tool has no DOCKER-USER chain; is Docker running?" >&2
			exit 1
		fi
		# Docker publishes no IPv6 port while its IPv6 support is off.
		echo "origin-firewall: $tool has no DOCKER-USER chain; IPv6 publishing is off, nothing to filter"
		return 0
	fi
	"$tool" -N "$chain" 2>/dev/null || true
	"$tool" -F "$chain"
	count=0
	for range in $ranges; do
		case $family:$range in
		ipv4:*:* | ipv6:*.*) continue ;;
		ipv4:* | ipv6:*:*) ;;
		*) continue ;;
		esac
		"$tool" -A "$chain" -s "$range" -j RETURN
		count=$((count + 1))
	done
	if [ "$count" -eq 0 ]; then
		echo "origin-firewall: no $family ranges in $caddyfile" >&2
		exit 1
	fi
	"$tool" -A "$chain" -j DROP
	for port in 80 443; do
		if ! "$tool" -C DOCKER-USER -i "$interface" -p tcp -m conntrack \
			--ctorigdstport "$port" --ctdir ORIGINAL -j "$chain" 2>/dev/null; then
			"$tool" -I DOCKER-USER -i "$interface" -p tcp -m conntrack \
				--ctorigdstport "$port" --ctdir ORIGINAL -j "$chain"
		fi
	done
	echo "origin-firewall: $family ports 80 and 443 on $interface admit $count Cloudflare ranges"
}

apply iptables ipv4
apply ip6tables ipv6
