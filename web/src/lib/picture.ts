/** An image box that fills the screen shows its picture whole and keeps its shape
 * (object-fit: contain), with dark bands beside or above it. Whether a point lies in those
 * bands rather than on the picture. */
export function outsidePicture(image: HTMLImageElement, x: number, y: number): boolean {
  const box = image.getBoundingClientRect();
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || !naturalHeight || !box.width || !box.height) return false;
  const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  const left = box.left + (box.width - width) / 2;
  const top = box.top + (box.height - height) / 2;
  return x < left || y < top || x > left + width || y > top + height;
}
