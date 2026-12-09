import type { Project, User } from './contracts.ts';

export function canSeeProject(user: User, project: Project): boolean {
    return project.ownerId === user.id || project.memberIds.includes(user.id) ||
        (user.role === 'admin' && project.visibility !== 'private');
}

/** Use alongside the explicit owner/member branches in paginated project projections. */
export const administratorProjectAccess = "(?='admin' AND COALESCE(json_extract(p.data,'$.visibility'),'')<>'private')";
