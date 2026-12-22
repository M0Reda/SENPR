// The access token is kept ONLY in memory (never in cookies or localStorage),
// so an injected script cannot steal it from storage. On page reload the
// session is restored from the HttpOnly refresh cookie (see authService.init).

let accessToken = null;
let mustChangePassword = false;
const listeners = new Set();

export const getAccessToken = () => accessToken;
export const getMustChangePassword = () => mustChangePassword;

export const setSession = (authResponse) => {
  accessToken = authResponse?.accessToken || authResponse?.token || null;
  mustChangePassword = !!authResponse?.mustChangePassword;
  listeners.forEach((fn) => fn());
};

export const setMustChangePassword = (value) => {
  mustChangePassword = value;
  listeners.forEach((fn) => fn());
};

export const clearSession = () => {
  accessToken = null;
  mustChangePassword = false;
  listeners.forEach((fn) => fn());
};

export const onSessionChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
