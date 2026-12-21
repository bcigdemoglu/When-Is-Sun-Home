/**
 * CSS custom properties (`--name`) in React `style` objects: the app sets its
 * layout variables this way (the sheet's detents, the map's insets, a grid's
 * column count), and they are as typed as any other style property.
 */
import "react";

declare module "react" {
  interface CSSProperties {
    [customProperty: `--${string}`]: string | number | undefined;
  }
}
