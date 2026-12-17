export function createPickedMarkerElement(): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = "map-picked-location-marker";
  element.setAttribute("aria-hidden", "true");
  const image = document.createElement("img");
  image.src = "/brand/mascots/map-markers/lime-pin.png";
  image.alt = "";
  element.append(image);
  return element;
}
