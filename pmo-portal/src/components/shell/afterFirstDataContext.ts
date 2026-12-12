import { createContext, useContext } from 'react';

/** Bare renders (tests, light shell) have no gate: reads start at once, as before. */
export const AfterFirstDataContext = createContext(true);

/** True after the opening screen is ready or the browser is idle after a slow start (sticky across navigation). */
export const useAfterFirstData = (): boolean => useContext(AfterFirstDataContext);
