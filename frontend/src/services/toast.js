// Tiny event-based toast API usable from components and plain modules (e.g. the axios interceptor).
const listeners = new Set();
let nextId = 1;

const push = (type, message, duration = 4000) => {
  const item = { id: nextId++, type, message, duration };
  listeners.forEach((fn) => fn(item));
  return item.id;
};

export const toast = {
  success: (msg, duration) => push('success', msg, duration),
  error: (msg, duration) => push('error', msg, duration ?? 6000),
  info: (msg, duration) => push('info', msg, duration),
};

export const subscribeToasts = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
