import { useEffect, useState } from 'react';
import { fetchMeta } from '../api/client.js';

let cache = null;
const subscribers = new Set();

function notify() {
  for (const cb of subscribers) cb(cache);
}

export function useMeta() {
  const [meta, setMeta] = useState(cache);

  useEffect(() => {
    subscribers.add(setMeta);
    if (cache == null) {
      fetchMeta()
        .then((m) => {
          cache = m;
          notify();
        })
        .catch(() => {
          cache = { mockMode: false, error: true };
          notify();
        });
    }
    return () => {
      subscribers.delete(setMeta);
    };
  }, []);

  return meta;
}
