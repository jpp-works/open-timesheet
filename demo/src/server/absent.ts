// What the demo does not have: real accounts, emails and stored files. The app's actions already
// refuse these operations in a demo company; if one ever got here, it fails instead of pretending
// it worked.
const absent = (): never => {
  throw new Error("Not available in the demo.");
};

export const auth = { api: {} } as Record<string, unknown>;
export const fileStorage = absent;
export const sendEmail = absent;
export const invitationEmail = absent;
export const temporaryPasswordEmail = absent;
export const signOutAction = absent;
export const changePasswordAction = absent;
export const signInAction = absent;
export const requestPasswordResetAction = absent;

/** Email warnings for notifications: they are never sent in the demo (as in the app). */
export const warnByEmail = () => {};
