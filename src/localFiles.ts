import type { LocalFile } from "./core";
export const imageTypes = "image/png,image/jpeg,image/webp";
export const fileTypes = imageTypes + ",application/pdf,text/plain";
export async function addFiles(
  saved: LocalFile[],
  incoming: File[],
  inline: boolean,
) {
  if (
    saved.length + incoming.length > 6 ||
    [...saved, ...incoming].reduce((n, f) => n + f.size, 0) > 1048576
  )
    throw Error("limit");
  const files = await Promise.all(
    incoming.map(async (file) => {
      if (
        !(inline ? imageTypes : fileTypes).split(",").includes(file.type) ||
        !file.size ||
        !/\.(png|webp|jpe?g|pdf|txt)$/i.test(file.name)
      )
        throw Error("type");
      if (file.type.startsWith("image/")) {
        const image = await createImageBitmap(file);
        const size = image.width * image.height;
        image.close();
        if (size > 16000000) throw Error("dimensions");
      }
      const url = await new Promise<string>((ok, fail) => {
        const reader = new FileReader();
        reader.onload = () => ok(String(reader.result));
        reader.onerror = fail;
        reader.readAsDataURL(file);
      });
      return {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        inline,
        url,
      };
    }),
  );
  return [...saved, ...files];
}
