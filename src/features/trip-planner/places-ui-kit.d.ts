// Kiểu JSX cho các custom element của Google Places UI Kit (React 19)
import type { DetailedHTMLProps, HTMLAttributes } from "react";

type El<T = object> = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & T;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "gmp-basic-place-autocomplete": El<{ "included-region-codes"?: string; placeholder?: string }>;
      "gmp-place-details-compact": El<{ orientation?: google.maps.places.PlaceDetailsOrientationString }>;
      "gmp-place-details-place-request": El;
      "gmp-place-all-content": El;
    }
  }
}
