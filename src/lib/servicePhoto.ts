const photos = new Set(['laser-deep-bikini', 'laser-full-legs', 'laser-underarms', 'skincare-ingrown-therapy', 'sugaring-deep-bikini', 'sugaring-full-legs', 'sugaring-underarms', 'wax-full-legs', 'wax-polymer-bikini']);
export function servicePhoto(service: {slug: string; image_url: string | null}) {
  if(service.image_url?.startsWith("/api/media?id="))return service.image_url;
  return photos.has(service.slug) ? `/studio/${service.slug}.webp` : service.image_url || "/studio/studio.webp";
}
