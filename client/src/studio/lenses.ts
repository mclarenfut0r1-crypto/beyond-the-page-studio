export const lenses = [
  {
    id: "noel",
    name: "Christmas Code",
    subtitle: "Festive character portrait",
    title: "Christmas",
    italic: "Terminal",
    colors: ["#30684c", "#bd4650", "#dfb863"],
    description:
      "Pine-green code, berry-red brackets and gold stars follow the light and shade of your face.",
    note: "Small punctuation marks leave shadows dark, while dense characters catch the light. Enable motion to let the code shift within the frame.",
  },
  {
    id: "dots",
    name: "Dot Mosaic",
    subtitle: "Color-sampled circles",
    title: "Dot",
    italic: "Mosaic",
    colors: ["#192837", "#738b9f", "#d69b77"],
    description:
      "Circles borrow the portrait's colors, leaving a dark background visible between them.",
    note: "The gaps keep individual dots distinct up close. From farther away, the larger pattern brings the face back into focus.",
  },
  {
    id: "ripple",
    name: "Optical Rings",
    subtitle: "High-contrast contours",
    title: "Optical",
    italic: "Rings",
    colors: ["#131313", "#dccb17", "#fff331"],
    description:
      "Black and yellow rings curve around facial features, changing width with the light.",
    note: "Wider black bands describe the shadows; yellow shows through in the highlights. The continuous lines keep the portrait readable without using its original colors.",
  },
  {
    id: "bricks",
    name: "Studded Bricks",
    subtitle: "Raised toy-block texture",
    title: "Studded",
    italic: "Bricks",
    colors: ["#80aab1", "#c1b285", "#866b48"],
    description:
      "The portrait becomes a wall of colored square bricks with round studs.",
    note: "Each square takes its color from the portrait. A highlight on one side of each stud gives the flat grid a sense of depth.",
  },
  {
    id: "blue",
    name: "Cobalt Pixels",
    subtitle: "Cool-toned tile grid",
    title: "Cobalt",
    italic: "Pixels",
    colors: ["#091344", "#234ccb", "#bdebf6"],
    description:
      "Fine square tiles rebuild the face in deep cobalt and bright icy cyan.",
    note: "The palette separates shadows from highlights through brightness. Thin seams define each tile while preserving small details around the eyes.",
  },
] as const;
export type LensId = (typeof lenses)[number]["id"];
export const PORTRAIT_URL = `${import.meta.env.BASE_URL}portrait-study.webp`;
