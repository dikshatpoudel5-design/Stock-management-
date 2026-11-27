import { createContext, useContext } from 'react';

/* print({ kind, ... }) renders the document into the print area and opens the browser print dialog. */
export const PrintCtx = createContext(() => {});
export function usePrint() { return useContext(PrintCtx); }
