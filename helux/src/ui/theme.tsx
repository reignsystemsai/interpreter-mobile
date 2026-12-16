import { createContext, useContext, type PropsWithChildren } from 'react';

const blue = { accent: '#2F6BFF', light: '#9DBBFF', deep: '#1A2F68', rgb: '47,107,255' };
const red = { accent: '#D22630', light: '#FFA4AC', deep: '#681A24', rgb: '210,38,48' };
export type HeluxColor = 'blue' | 'red';

const Theme = createContext(blue);

export function HeluxTheme({ color, children }: PropsWithChildren<{ color: HeluxColor }>) {
  return <Theme.Provider value={color === 'red' ? red : blue}>{children}</Theme.Provider>;
}

export function useHeluxTheme() {
  return useContext(Theme);
}
