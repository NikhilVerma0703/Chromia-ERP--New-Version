// Whichever login attendance-check.ts or daily-activities-check.ts is acting as just now.
module.exports = {
  currentUser: async () => globalThis.__attendanceUser,
};
