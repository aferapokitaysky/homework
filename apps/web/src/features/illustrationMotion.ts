const motionByImage: Record<string, string> = {
  "friends-city.png": "city",
  "lime-bell.png": "bell",
  "scene-01-02.png": "greeting",
  "friends-chat.png": "greeting",
  "friends-party.png": "greeting",
  "friends-avatar.png": "profile",
  "friends-music.png": "music",
  "lime-palette.png": "art",
  "orange-magnifier.png": "search",
  "lime-trophy.png": "reviews",
};

export function illustrationMotion(image: string): string | undefined {
  return motionByImage[image.split("/").at(-1) ?? ""];
}
