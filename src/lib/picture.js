// A chosen file as the picture the directory keeps: a square JPEG, cut at the centre.
export const SIZE = 256;

export async function squareJpeg(file) {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';                       // behind a see-through PNG
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  image.close?.();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}
