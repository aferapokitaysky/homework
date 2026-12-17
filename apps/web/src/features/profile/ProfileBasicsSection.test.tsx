import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_PROFILE_DESCRIPTION_LENGTH,
  MAX_PROFILE_IMAGE_BYTES,
  ProfileBasicsSection,
  validateProfileImage,
} from "./ProfileBasicsSection";

function createFile(type: string, size: number): File {
  return { type, size } as File;
}

describe("данные профиля", () => {
  it("предлагает отменить выбор нового файла без удаления сохранённого фото", () => {
    const html = renderToStaticMarkup(<ProfileBasicsSection avatarUrl="/avatar.webp" selectedFile={createFile("image/png", 1024)}
      description="" onAvatarChange={vi.fn()} onAvatarReset={vi.fn()} onDescriptionChange={vi.fn()} />);
    expect(html).toContain("Отменить выбор");
    expect(html).not.toContain(">Удалить</button>");
  });

  it("принимает JPEG, PNG и WebP размером до 5 МБ включительно", () => {
    expect(validateProfileImage(createFile("image/jpeg", 1))).toBeNull();
    expect(validateProfileImage(createFile("image/png", MAX_PROFILE_IMAGE_BYTES))).toBeNull();
    expect(validateProfileImage(createFile("image/webp", 1024))).toBeNull();
  });

  it("отклоняет неподдерживаемый формат, пустой файл и превышение размера", () => {
    expect(validateProfileImage(createFile("image/gif", 1024))).toContain("JPEG, PNG или WebP");
    expect(validateProfileImage(createFile("image/png", 0))).toContain("Файл пустой");
    expect(validateProfileImage(createFile("image/jpeg", MAX_PROFILE_IMAGE_BYTES + 1))).toContain("5 МБ");
  });

  it("показывает счётчик описания и сообщает о сохранении и ошибке", () => {
    const html = renderToStaticMarkup(
      <ProfileBasicsSection
        avatarUrl="/avatar.webp"
        description="Тестовое описание"
        isSaving
        errorMessage="Не удалось сохранить изменения."
        onAvatarChange={vi.fn()}
        onDescriptionChange={vi.fn()}
      />,
    );


    expect(html).toContain(`17/${MAX_PROFILE_DESCRIPTION_LENGTH}`);
    expect(html).toContain('role="status"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Не удалось сохранить изменения.");
    expect(html).toContain('alt="Фото профиля"');
  });

  it("показывает пустой preview без инициалов, оставляя fallback родительской странице", () => {
    const html = renderToStaticMarkup(
      <ProfileBasicsSection description="" onAvatarChange={vi.fn()} onDescriptionChange={vi.fn()} />,
    );

    expect(html).toContain("Выбрать фото");
    expect(html).toContain("Коротко о себе");
    expect(html).toContain('aria-hidden="true"><circle');
    expect(html).not.toContain('aria-label="Д"');
  });
});
