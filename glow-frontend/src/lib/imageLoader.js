/**
 * Cloudinary loader for next/image.
 * Cloudinary's CDN resizes and converts (AVIF/WebP) the image, so phones get a
 * small file and the VPS does no image work. Other images keep Next's optimizer.
 *
 *   <Image src={src} loader={loaderFor(src)} ... />
 */
const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/;

export function cloudinaryLoader({ src, width }) {
  const m = src.match(CLOUDINARY_UPLOAD);
  return m ? `${m[1]}f_auto,q_auto,c_limit,w_${width}/${m[2]}` : src;
}

/** Returns the Cloudinary loader for Cloudinary URLs, otherwise undefined (Next's default). */
export function loaderFor(src) {
  return typeof src === "string" && CLOUDINARY_UPLOAD.test(src) ? cloudinaryLoader : undefined;
}
