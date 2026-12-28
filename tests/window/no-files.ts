/** The tests' helpers read files in Node; in the window nothing asks them to. */
export const readFile = async (): Promise<never> => {
  throw new Error('There are no files here.');
};
export const fileURLToPath = (url: URL | string): string => String(url);
