/** Same roles and rules as functions/src/family.ts. The server decides; here they only hide what a person cannot do. */
export type FamilyRole = 'owner' | 'admin' | 'editor' | 'commenter' | 'viewer';

export const ROLES: Record<FamilyRole, { label: string; help: string }> = {
  owner: { label: 'Responsável', help: 'Faz tudo, cuida do plano e escolhe os administradores.' },
  admin: { label: 'Administrador', help: 'Faz tudo do Editor e também convida e remove pessoas.' },
  editor: { label: 'Editor', help: 'Compartilha, edita, reagenda e marca como feito.' },
  commenter: { label: 'Comentador', help: 'Vê os compromissos e escreve comentários.' },
  viewer: { label: 'Visualizador', help: 'Só vê os compromissos.' },
};

const CAN: Record<FamilyRole, ReadonlyArray<'manage' | 'edit' | 'comment'>> = {
  owner: ['manage', 'edit', 'comment'],
  admin: ['manage', 'edit', 'comment'],
  editor: ['edit', 'comment'],
  commenter: ['comment'],
  viewer: [],
};

export const can = (role: FamilyRole | undefined, action: 'manage' | 'edit' | 'comment'): boolean => !!role && !!CAN[role]?.includes(action);

/** Roles this person may give. Only the owner makes administrators. */
export const grantableRoles = (by: FamilyRole): FamilyRole[] =>
  by === 'owner' ? ['admin', 'editor', 'commenter', 'viewer'] : by === 'admin' ? ['editor', 'commenter', 'viewer'] : [];

/** Whether `by` may open the panel of this member, and change the role. */
export const canChangeRole = (by: FamilyRole, target: FamilyRole): boolean => target !== 'owner' && (by === 'owner' || (by === 'admin' && target !== 'admin'));
export const canRemove = (by: FamilyRole, target: FamilyRole): boolean => target !== 'owner' && can(by, 'manage');
