import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EventChat } from "./EventChat";
import { EventEditor } from "./EventEditor";
import { EventInvitationInbox, EventInvitations } from "./EventInvitations";
import { ParticipationManagement } from "./ParticipationManagement";
import { VenueSearch } from "./VenueSearch";

vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));

const eventId = "8d056b84-8d03-4b14-bc8a-792fb7496b07";

describe("экраны событий", () => {
  it("оставляет одну форму события и отдельный поиск адреса без вложенной формы", () => {
    const html = renderToStaticMarkup(
      <EventEditor save={vi.fn()} close={vi.fn()} />,
    );

    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).toContain('role="search"');
    expect(html).toContain("Название места");
    expect(html).toContain("Найти адрес на карте");
    expect(html).toContain('aria-label="Место на карте"');
    expect(html).toContain("Где встречаемся");
    expect(html).toContain("Опубликовать событие");
    expect(html).toContain("Создать событие");
  });

  it("не отправляет форму при поиске адреса и сохраняет доступные подписи", () => {
    const html = renderToStaticMarkup(
      <VenueSearch value="" onChange={vi.fn()} onSelect={vi.fn()} />,
    );

    expect(html).not.toContain("<form");
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('type="button"');
    expect(html).toContain('autoComplete="street-address"');
    expect(html).toContain("OpenStreetMap");
  });

  it("не подключает чат до открытия панели", () => {
    const html = renderToStaticMarkup(<EventChat eventId={eventId} userId="user-1" />);

    expect(html).toContain("Чат события");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Открыть");
    expect(html).not.toContain('role="log"');
  });

  it("сохраняет заголовок чата для гостя без подключения", () => {
    const html = renderToStaticMarkup(<EventChat eventId={eventId} userId="" />);
    expect(html).toContain("Чат события");
    expect(html).toContain("Войдите, чтобы открыть чат события.");
    expect(html).not.toContain('role="log"');
  });

  it("показывает загрузку списка друзей и пустое состояние входящих приглашений", () => {
    const invitationManager = renderToStaticMarkup(
      <EventInvitations eventId={eventId} canInvite />,
    );
    const inbox = renderToStaticMarkup(<EventInvitationInbox onAccepted={vi.fn()} />);

    expect(invitationManager).toContain("Загружаем список друзей…");
    expect(inbox).toContain("Приглашения</h2>");
    expect(inbox).toContain("atlas-02%2Fscene-01-02.png");
    expect(inbox).toContain("Приглашений пока нет");
  });

  it("обозначает загрузку заявок на участие", () => {
    const html = renderToStaticMarkup(
      <ParticipationManagement eventId={eventId} attendees={4} onApproved={vi.fn()} />,
    );

    expect(html).toContain("4 подтверждено");
    expect(html).toContain("Загружаем заявки…");
    expect(html).toContain('aria-busy="true"');
  });
});
