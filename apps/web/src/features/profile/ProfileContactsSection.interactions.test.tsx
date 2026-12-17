// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProfileContactsSection, type ProfileContactsValue } from "./ProfileContactsSection";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const contacts: ProfileContactsValue = {
  contactEmail: "hello@example.test",
  contactPhone: "",
  contactTelegram: "poruch_user",
  showContactsToFriendsAndParticipants: true,
};

it("блокирует повторную отправку и сохраняет значения после ошибки", async () => {
  let rejectSave: (reason: Error) => void = () => {};
  const onSave = vi.fn()
    .mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectSave = reject; }))
    .mockResolvedValueOnce(undefined);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ProfileContactsSection value={contacts} onSave={onSave} isSaving={false} />));
    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => rejectSave(new Error("Нет связи")));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Повторите попытку");
    expect(container.querySelector<HTMLInputElement>('[name="contactEmail"]')?.value).toBe(contacts.contactEmail);
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(onSave).toHaveBeenLastCalledWith(contacts);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("сохранены");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("блокирует поля на время сохранения", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ProfileContactsSection value={contacts} onSave={vi.fn()} isSaving />));
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs).toHaveLength(4);
    expect(inputs.every(input => input.disabled)).toBe(true);
  } finally {
    act(() => root.unmount());
  }
});
