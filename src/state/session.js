import { createContext, useContext } from 'react';
import { can as canDo } from '../lib/permissions.js';

export const SessionCtx = createContext(null);

/* { user, logout, can(perm) } for the signed-in user. */
export function useSession() {
  const s = useContext(SessionCtx);
  return { ...s, can: (perm) => canDo(s?.user, perm) };
}
