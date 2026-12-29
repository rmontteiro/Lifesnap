const MESSAGES: Record<string, string> = {
  'family-plan-required': 'Quem convida precisa do plano Família ativo.',
  'family-full': 'A família já tem o número de pessoas que o plano cobre, contando os convites em aberto.',
  'owner-only': 'Só o responsável pela família pode fazer isso.',
  'role-not-allowed': 'Seu papel na família não permite fazer isso.',
  'role-invalid': 'Escolha um papel da lista.',
  'comment-invalid': 'Escreva um comentário de até 500 caracteres.',
  'too-many-comments': 'Este compromisso chegou ao limite de comentários. Apague um antigo para escrever outro.',
  'already-in-family': 'Você já está em uma família. Saia dela antes de entrar em outra.',
  'not-in-family': 'Você não faz mais parte desta família.',
  'invite-invalid': 'Código não encontrado. Confira as letras e os números com quem convidou você.',
  'invite-used': 'Este convite já foi usado. Peça um novo a quem convidou você.',
  'invite-expired': 'Este convite venceu. Peça um novo a quem convidou você.',
  'too-many-attempts': 'Muitas tentativas com código errado. Tente de novo amanhã.',
  'member-not-found': 'Esta pessoa não está mais na família.',
  'event-not-found': 'Este compromisso não está mais na família.',
  'not-participant': 'Você não está entre os convidados deste compromisso.',
  'search-invalid': 'Confira o período e a duração da busca.',
  'availability-invalid': 'Não foi possível enviar seus horários ocupados.',
  'too-many-events': 'A família chegou ao limite de compromissos compartilhados.',
};

/** Why a family action failed, in the person's words. */
export function familyProblem(error: unknown): string {
  const reason = (error as { details?: { reason?: string } } | null)?.details?.reason;
  return (reason && MESSAGES[reason]) || 'Não conseguimos falar com o servidor. Verifique a internet e tente de novo.';
}

/** Text sent by WhatsApp, SMS or e-mail. */
export function inviteMessage(code: string, expiresAt: number): string {
  return `Entre na nossa família no LifeSnap para vermos os mesmos compromissos.\n\n1. Abra o LifeSnap e entre com sua conta Google.\n2. Toque em Família e digite o código: ${code}\n\nO código vale para uma pessoa, até ${expiryLabel(expiresAt)}.`;
}

/** "30/12 às 18:05". */
export function expiryLabel(expiresAt: number): string {
  const d = new Date(expiresAt);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}/${two(d.getMonth() + 1)} às ${two(d.getHours())}:${two(d.getMinutes())}`;
}
