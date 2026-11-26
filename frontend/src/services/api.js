// Thin wrapper around the secure preload bridge (window.api).
export async function call(channel, payload) {
  if (!window.api) throw new Error('This page must run inside the Electron app (use "npm run dev").');
  const res = await window.api.invoke(channel, payload);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

export function on(channel, callback) {
  if (!window.api) return () => {};
  return window.api.on(channel, callback);
}
