import { useEffect, useState, type ComponentType } from 'react';

// Reveal a separately loaded component as soon as its import resolves.
export function loadComponent<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>, message = 'Loading page…') {
  let cached: ComponentType<Props> | undefined;
  return function LoadedComponent(props: Props) {
    const [Page, setPage] = useState(() => cached);
    const [error, setError] = useState<Error>();
    useEffect(() => {
      if (Page) return;
      let active = true;
      load().then(module => {
        cached = module.default;
        if (active) setPage(() => module.default);
      }, reason => { if (active) setError(new Error(String(reason))); });
      return () => { active = false; };
    }, [Page]);
    if (error) throw error;
    return Page ? <Page {...props} /> : <p role="status">{message}</p>;
  };
}
