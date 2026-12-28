/**
 * With how many decimals lengths and coordinates are shown.  Each place that shows them has a
 * number of its own that suits it; a model can tell another for all of them (DocumentProperties,
 * Precision), which the session sets here whenever its model changes.
 */
let told: number | null = null;
export const showPlaces = (n: number | undefined): void => {
  told = n ?? null;
};
export const shownPlaces = (usual: number): number => told ?? usual;
