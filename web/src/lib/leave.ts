/** After logging out: load the gallery from scratch, so nothing stays in memory. */
export function leave(): void {
  window.location.assign("/");
}
