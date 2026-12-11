/**
 * The one measurement the window chrome is built from. The desktop main process derives the
 * macOS traffic-light position from it, and the renderer publishes it as `--titlebar-height`,
 * from which the sidebar's top row, every page's title row and the expand button take their
 * line. Nothing else in the app measures the top of the window.
 */
export const TITLEBAR_HEIGHT = 56;

/** The macOS window buttons are 14pt tall. */
const TRAFFIC_LIGHT_SIZE = 14;
/** Distance from the window's left edge to the first button. */
export const TRAFFIC_LIGHT_X = 16;

/** The y that centres the traffic lights on the titlebar row. */
export const trafficLightY = (height: number = TITLEBAR_HEIGHT): number =>
  Math.round(height / 2 - TRAFFIC_LIGHT_SIZE / 2);
