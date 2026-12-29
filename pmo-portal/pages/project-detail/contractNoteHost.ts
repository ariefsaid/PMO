import { createContext } from 'react';

/** The place at the top of the Contract tab where the parts below put a line that must be read first (#3845). Null = no such page around the part. */
export const ContractNoteHostContext = createContext<HTMLElement | null>(null);
