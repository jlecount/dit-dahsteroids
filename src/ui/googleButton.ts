/**
 * Loads the Google Identity Services script once and renders its "Sign in with Google" button into a host element.
 * Owns only the script loading and the button; what a credential means is decided by the caller.
 */

const GOOGLE_IDENTITY_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface GoogleIdentityApi {
  accounts: {
    id: {
      initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
      renderButton(host: HTMLElement, options: { theme: string; text: string }): void;
    };
  };
}

let scriptLoading: Promise<void> | null = null;

/** Resolves once the script is loaded. A failed load clears the cached promise so a later call tries again. */
function loadGoogleIdentityScript(): Promise<void> {
  if (scriptLoading === null) {
    scriptLoading = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GOOGLE_IDENTITY_SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        scriptLoading = null;
        reject(new Error('Google Identity Services script failed to load'));
      };
      document.head.append(script);
    });
  }
  return scriptLoading;
}

/** Renders the Google sign-in button into `host`. Rejects if the script fails to load. */
export async function renderGoogleButton(host: HTMLElement, clientId: string, onCredential: (credential: string) => void): Promise<void> {
  await loadGoogleIdentityScript();
  const identity = (window as unknown as { google?: GoogleIdentityApi }).google;
  if (identity === undefined) throw new Error('Google Identity Services script loaded without the google.accounts.id API');
  identity.accounts.id.initialize({ client_id: clientId, callback: (response) => onCredential(response.credential) });
  identity.accounts.id.renderButton(host, { theme: 'filled_black', text: 'continue_with' });
}
