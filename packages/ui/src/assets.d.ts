// Image imports as Next.js gives them to the apps that build this package.
declare module "*.png" {
  const image: { src: string; width: number; height: number };
  export default image;
}
