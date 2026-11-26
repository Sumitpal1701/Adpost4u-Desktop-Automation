import { useEffect, useState } from 'react';
import { call, on } from '../services/api.js';

export function useAutomationState() {
  const [state, setState] = useState(null);
  useEffect(() => {
    call('automation:state').then(setState).catch(() => {});
    return on('automation:state', setState);
  }, []);
  return state;
}
