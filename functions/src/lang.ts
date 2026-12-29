/** The language of the app of who calls. Portuguese is the default, so older builds keep working. */
export type Lang = 'pt' | 'en' | 'es';

export const parseLang = (value: unknown): Lang => (value === 'en' || value === 'es' ? value : 'pt');

/** How the prompts, written in Portuguese, name each language. */
export const LANGUAGE_NAME: Record<Lang, string> = { pt: 'português', en: 'inglês', es: 'espanhol' };
