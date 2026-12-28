import { FoodCameraFallback, type FoodCameraProps } from './FoodCameraFallback';

/**
 * The food camera in a browser (spec 038 AC9): no live camera; the browser's own picker and the typed
 * code. The Expo camera does not say which barcodes it reads on the web, so codes are typed there.
 */
export function FoodCamera(props: FoodCameraProps) {
  return <FoodCameraFallback {...props} systemCamera />;
}
