
import { t } from '../i18n';/** Same roles and rules as functions/src/family.ts. The server decides; here they only hide what a person cannot do. */
export type FamilyRole = 'owner' | 'admin' | 'editor' | 'commenter' | 'viewer';

export const ROLES: Record<FamilyRole, { label: string; help: string }> = {
  owner: { label: t('Responsável'), help: t('Faz tudo, cuida do plano e escolhe os administradores.') },
  admin: { label: t('Administrador'), help: t('Faz tudo do Editor e também convida e remove pessoas.') },
  editor: { label: t('Editor'), help: t('Compartilha, edita, reagenda e marca como feito.') },
  commenter: { label: t('Comentador'), help: t('Vê os compromissos e escreve comentários.') },
  viewer: { label: t('Visualizador'), help: t('Só vê os compromissos.') },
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
