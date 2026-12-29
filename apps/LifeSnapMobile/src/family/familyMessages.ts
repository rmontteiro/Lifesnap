
import { t, dayMonth } from '../i18n';const MESSAGES: Record<string, string> = {
  'family-plan-required': t('Quem convida precisa do plano Família ativo.'),
  'family-full': t('A família já tem o número de pessoas que o plano cobre, contando os convites em aberto.'),
  'owner-only': t('Só o responsável pela família pode fazer isso.'),
  'role-not-allowed': t('Seu papel na família não permite fazer isso.'),
  'role-invalid': t('Escolha um papel da lista.'),
  'comment-invalid': t('Escreva um comentário de até 500 caracteres.'),
  'too-many-comments': t('Este compromisso chegou ao limite de comentários. Apague um antigo para escrever outro.'),
  'already-in-family': t('Você já está em uma família. Saia dela antes de entrar em outra.'),
  'not-in-family': t('Você não faz mais parte desta família.'),
  'invite-invalid': t('Código não encontrado. Confira as letras e os números com quem convidou você.'),
  'invite-used': t('Este convite já foi usado. Peça um novo a quem convidou você.'),
  'invite-expired': t('Este convite venceu. Peça um novo a quem convidou você.'),
  'too-many-attempts': t('Muitas tentativas com código errado. Tente de novo amanhã.'),
  'member-not-found': t('Esta pessoa não está mais na família.'),
  'event-not-found': t('Este compromisso não está mais na família.'),
  'viewer-invalid': t('Confira quem será visto e o período.'),
  'viewer-not-found': t('Este acesso terminou.'),
  'not-participant': t('Você não está entre os convidados deste compromisso.'),
  'search-invalid': t('Confira o período e a duração da busca.'),
  'availability-invalid': t('Não foi possível enviar seus horários ocupados.'),
  'too-many-events': t('A família chegou ao limite de compromissos compartilhados.'),
};

/** Why a family action failed, in the person's words. */
export function familyProblem(error: unknown): string {
  const reason = (error as { details?: { reason?: string } } | null)?.details?.reason;
  return (reason && MESSAGES[reason]) || t('Não conseguimos falar com o servidor. Verifique a internet e tente de novo.');
}

/** Text sent by WhatsApp, SMS or e-mail. */
export function inviteMessage(code: string, expiresAt: number): string {
  return t('Entre na nossa família no LifeSnap para vermos os mesmos compromissos.\n\n1. Abra o LifeSnap e entre com sua conta Google.\n2. Toque em Família e digite o código: {0}\n\nO código vale para uma pessoa, até {1}.', code, expiryLabel(expiresAt));
}

export function viewerMessage(code: string, expiresAt: number): string {
  return t('Convidei você para ver parte da agenda da minha família no LifeSnap (só leitura).\n\n1. Instale o LifeSnap e entre com sua conta Google.\n2. Toque em Mais › Agendas que acompanho e digite o código: {0}\n\nO código vale para uma pessoa, até {1}.', code, expiryLabel(expiresAt));
}

/** "Sem prazo" or "de 30/12 às 08:00 até 02/01 às 18:00". */
export const periodLabel = (from: number | null, to: number | null) =>
  from === null || to === null ? t('Sem prazo definido') : t('De {0} até {1}', expiryLabel(from), expiryLabel(to));

/** "30/12 às 18:05". */
export function expiryLabel(expiresAt: number): string {
  const d = new Date(expiresAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return t('{0} às {1}:{2}', dayMonth(d), two(d.getHours()), two(d.getMinutes()));
}
