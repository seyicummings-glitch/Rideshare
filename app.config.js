// Adds the Expo project link from .env, so it stays out of the shared code.
// iPhones need it: Expo Go only opens a project for members of its Expo account.
module.exports = ({ config }) => {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  const owner = process.env.EXPO_OWNER;
  return {
    ...config,
    ...(owner ? { owner } : {}),
    extra: { ...config.extra, ...(projectId ? { eas: { projectId } } : {}) },
  };
};
