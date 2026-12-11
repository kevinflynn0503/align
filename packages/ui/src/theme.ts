import { createTheme, type MantineColorsTuple } from "@mantine/core";

import {
  comboboxTransition,
  modalTransition,
  notificationsMotion,
  popoverTransition,
  tooltipTransition,
} from "./theme/motion-theme.js";

/** Tutti purple as Mantine's primary; neutrals come from CSS variables in styles.css. */
const violet: MantineColorsTuple = [
  "#f1f0fd",
  "#e2e0fb",
  "#c6c3f6",
  "#a8a3f1",
  "#8f8aed",
  "#7c78ea",
  "#6d7ff5",
  "#5b62d8",
  "#4f55c0",
  "#4147a8",
];

/**
 * What every floating layer gets instead of elevation: the panel colour, one
 * `--line-2` hairline (drawn in styles.css) and the shared radius (32 §12.2 V1).
 */
const floating = { shadow: "none", radius: "md" } as const;

/**
 * Every field is the same object: one size, one radius, one row height
 * (`--input-height-sm` is `--row` in styles.css), so a select next to a text
 * input or an autocomplete lines up without per-screen styling.
 */
const field = { defaultProps: { size: "sm", radius: "md" } } as const;

export const theme = createTheme({
  fontFamily: "var(--font-sans)",
  fontFamilyMonospace: "var(--font-mono)",
  headings: { fontFamily: "var(--font-sans)", fontWeight: "600" },
  primaryColor: "violet",
  // the accent needs lifting on dark for the same reason --purple does
  primaryShade: { light: 6, dark: 4 },
  colors: { violet },
  defaultRadius: "md",
  radius: { xs: "4px", sm: "6px", md: "10px", lg: "14px", xl: "18px" },
  fontSizes: { xs: "11.5px", sm: "12.5px", md: "13px", lg: "15px", xl: "17px" },
  lineHeights: { xs: "1.4", sm: "1.45", md: "1.5", lg: "1.6", xl: "1.65" },
  // every scale step is "no shadow": a layer is told apart by its hairline
  shadows: { xs: "none", sm: "none", md: "none", lg: "none", xl: "none" },
  cursorType: "default",
  // a system "reduce motion" turns every Mantine transition below into an instant change
  respectReducedMotion: true,
  focusRing: "auto",
  components: {
    Button: { defaultProps: { size: "sm", fw: 500 } },
    ActionIcon: { defaultProps: { variant: "subtle", color: "gray", size: "md" } },
    Tooltip: {
      defaultProps: { openDelay: 400, fz: "xs", radius: "sm", transitionProps: tooltipTransition },
    },
    Menu: { defaultProps: { ...floating, offset: 6, transitionProps: popoverTransition } },
    Popover: { defaultProps: { ...floating, offset: 6, transitionProps: popoverTransition } },
    Combobox: { defaultProps: { transitionProps: comboboxTransition } },
    Modal: {
      defaultProps: {
        ...floating,
        radius: "lg",
        overlayProps: { opacity: 0.25, blur: 0 },
        centered: true,
        transitionProps: modalTransition,
      },
    },
    Spotlight: { defaultProps: floating },
    Notification: { defaultProps: { radius: "md", withBorder: true } },
    Notifications: { defaultProps: notificationsMotion },
    Badge: { defaultProps: { radius: "sm", tt: "none", fw: 500 } },
    Tabs: { defaultProps: { color: "gray" } },
    Kbd: { defaultProps: { size: "xs" } },
    Select: field,
    MultiSelect: field,
    Autocomplete: field,
    TagsInput: field,
    NumberInput: field,
    PasswordInput: field,
    TextInput: field,
    Textarea: field,
  },
});
