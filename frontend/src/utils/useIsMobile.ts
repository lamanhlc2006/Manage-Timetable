import { useEffect, useState } from 'react';

/** True below `breakpoint` px wide; follows window resizes (UI-02). */
export const useIsMobile = (breakpoint = 768): boolean => {
  const query = `(max-width: ${breakpoint - 1}px)`;
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches;
  const [isMobile, setIsMobile] = useState<boolean>(get);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(query);
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, [query]);

  return isMobile;
};
