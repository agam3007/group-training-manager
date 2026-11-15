/** Present at the session (counts toward compliance). EXCUSED is neither present nor absent. */
export const isPresent = (status: string): boolean => status === "ATTENDED" || status === "LATE";
