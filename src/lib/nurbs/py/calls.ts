/** What passes between a script in Python and the window that does Rhino's methods for it. */

/** The answer to a call after the person has stopped the script. */
export const HALT = '$halt';

/** What went wrong with a call that was only sent off, told later: with the line the call stands in. */
export const late = (line: number, message: string): Error => new Error(`Late\n${line}\n${message}`);
export const isLate = (message: string): boolean => /^Late\n\d+\n/.test(message);
