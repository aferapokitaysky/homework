import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProfilePageFrame, ProfileRouteState } from "./ProfilePageFrame";

describe("состояния страниц профиля", () => {
  it("показывает доступную загрузку и навигацию обратно к карте", () => {
    const html = renderToStaticMarkup(
      <ProfilePageFrame title="Ваш профиль" description="Настройки аккаунта.">
        <ProfileRouteState title="Загружаем профиль" message="Проверяем вход в аккаунт." busy />
      </ProfilePageFrame>,
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('href="/"');
    expect(html).not.toContain("<dialog");
  });

  it("отображает явные состояния ошибки и отсутствующей сессии", () => {
    const error = renderToStaticMarkup(<ProfileRouteState title="Профиль не загрузился" message="Нет связи с сервером." messageRole="alert" action={<button>Повторить</button>} />);
    const anonymous = renderToStaticMarkup(<ProfileRouteState title="Войдите в аккаунт" message="Профиль доступен после входа." action={<button>Войти</button>} />);

    expect(error).toContain("Нет связи с сервером.");
    expect(error).toContain('role="alert"');
    expect(error).toContain("Повторить");
    expect(anonymous).toContain("Войдите в аккаунт");
    expect(anonymous).toContain("Войти");
  });
});
