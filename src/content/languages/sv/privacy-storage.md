---
portTarget: /privacy/storage
---

# Förteckning över cookies och lagring i webbläsaren

Den här webbplatsen har två poster i webbläsarens lagring. Den sätter inga cookies.

| Namn             | Typ                           | Ändamål                                                             |
| ---------------- | ----------------------------- | ------------------------------------------------------------------- |
| `valstara-theme` | Lokal lagring                 | Kommer ihåg om du har valt ljust eller mörkt tema                   |
| `cf.turnstile.u` | Lokal lagring från Cloudflare | Hjälper till att skydda ett formulär när dess Turnstile-widget körs |

Temainställningen är funktionell och identifierar dig inte. Cloudflare Turnstile läser och skriver `cf.turnstile.u` bara när widgeten i ett skyddat formulär körs. För säkerheten i formuläret du skickar stöder vi oss på undantaget i artikel 5.3 för det som är strikt nödvändigt. Webbplatsen använder inte lagring i webbläsaren för analys, annonser eller värvningar. Uppgifter om värvningar hanteras på servern. Webbplatsen kör inget API för att ta fingeravtryck av enheter.

Ingen information som inte är nödvändig lagras på eller hämtas från din enhet, så det finns ingen cookiebanner. Tre automatiska kontroller ser till det: en stoppar användning av cookies och lagring i webbplatsens kod som inte är godkänd, en stoppar API:er för fingeravtryck som webbplatsen kör, och en stoppar anrop till tredje part från sidorna som inte är godkända. Kontroller av de renderade sidorna går igenom varje sidas åtkomst till lagringen, den färdiga Turnstile-token i skyddade formulär och cookies.

Läs [integritetspolicyn](/privacy) för att se hur vi använder personuppgifter.
