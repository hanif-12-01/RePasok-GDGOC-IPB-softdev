const paths = {
  chevron: "M9 5l7 7-7 7",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  down: "M12 4v16m-6-6 6 6 6-6",
  swap: "M3 8h17m-5-5 5 5-5 5M21 16H4m5 5-5-5 5-5",
  spark: "M10 3c0 6-3 9-8 9 5 0 8 3 8 9 0-6 3-9 8-9-5 0-8-3-8-9ZM19 2v6m-3-3h6",
  box: "m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12L3 7m9 5 9-5M7.5 4.5l9 5v4",
  alert: "M10.4 4a1.85 1.85 0 0 1 3.2 0l8 14a1.85 1.85 0 0 1-1.6 2.8H4A1.85 1.85 0 0 1 2.4 18ZM12 9v4m0 3.5v.1",
  warehouse: "M3 21V7l9-5 9 5v14H3Zm4 0V10h10v11M7 14h10M7 17.5h10",
  todo: "M9 5H5v16h14V5h-4M9 3h6v4H9zM8 14l3 3 5-6",
  plus: "M5 12h14M12 5v14",
  refresh: "M20 5v5h-5M4 19v-5h5M5 9a8 8 0 0 1 15 1M4 14a8 8 0 0 0 15 1",
  send: "M3 3l18 9-18 9 3-9-3-9Zm3 9h15",
  history: "M3 4v6h6m-6 0a9 9 0 1 1 1 7M12 7v5l3 2",
  eye: "M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  check: "m5 12.5 4.6 4.6L19.5 7",
  close: "M6 6l12 12M18 6 6 18",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c1-4 4-5.5 7.500-5.500s6.500 1.500 7.500 5.500",
  search: "M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13Zm4.800-1.700L20 20",
  pencil: "M4 20l1-4L16.500 4.500l3 3L8 19l-4 1ZM14 7l3 3",
  trash: "M4 7h16M9.500 7V4h5v3M6.500 7l1 13h9l1-13M10 11v5.500M14 11v5.500",
  calendar: "M4 6h16v14H4zM4 10.500h16M8 3.500V8M16 3.500V8",
  chat: "M4 5h16v11.500h-8L7.500 20v-3.500H4z",
  shop: "M4 10.500V20h16v-9.500M3 9.500 5 4h14l2 5.500a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM10 20v-5h4v5",
  logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  expand: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
  hidden: "M3 3l18 18M9 5q7-2 13 7l-3 4M6 7l-4 5q6 9 13 7M10 10a3 3 0 0 0 4 4",
};

export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
      <path d={paths[name]} />
    </svg>
  );
}
