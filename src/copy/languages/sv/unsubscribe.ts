// Swedish copy from docs/translations/sv/copy/unsubscribe.md.

export const unsubscribeCopy = {
  meta: {
    title: 'E-postinställningar',
    description: 'Ändra vilka mejl du får från Valstara.',
  },
  confirm: {
    heading: 'Välj vad du vill stoppa',
    body: 'En länk i ett marknadsföringsmejl stoppar marknadsföringsmejlen. En länk i ett servicemejl stoppar alla mejl. Du kan också lämna väntelistan helt.',
    message: 'Avregistrera dig från de här mejlen',
    leave: 'Lämna väntelistan och stoppa alla mejl',
  },
  complete: {
    heading: 'Ditt val är sparat',
    body: 'Dina e-postinställningar är uppdaterade.',
  },
  invalid: {
    heading: 'Den här länken går inte att använda',
    body: 'Länken till dina e-postinställningar har gått ut eller är ogiltig.',
  },
  unavailable: {
    heading: 'Det gick inte',
    body: 'Ditt val sparades inte. Försök igen.',
    retry: 'Försök igen',
  },
  rateLimitedHeading: 'Vänta en stund',
  rateLimited: 'För många försök. Försök igen om några minuter.',
  invalidInput: 'Den här begäran gick inte att använda.',
} as const;
