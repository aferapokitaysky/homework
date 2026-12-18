import { HubConnectionBuilder, HubConnectionState, LogLevel } from "@microsoft/signalr";
import {
  apiBase, chatError, ChatAccessError, ChatError, getHubUrl, loadHistory, maxMessageBytes,
  parseChatMessage, realtimeToken, utf8Length, type ChatMessage,
} from "./chat";

export type ChatState =
  | { status: "connecting" | "reconnecting" | "connected" }
  | { status: "restricted"; message: string }
  | { status: "error"; message: string };

type ChatListener = {
  state: (state: ChatState) => void;
  receive: (messages: ChatMessage[]) => void;
};

export function connectChat(eventId: string, listener: ChatListener) {
  const lifetime = new AbortController();
  let history: AbortController | undefined;
  let token: Awaited<ReturnType<typeof realtimeToken>> | undefined;
  let ready = false;
  let pending: { content: string; id: string } | undefined;
  let sending = false;

  async function accessTokenFactory() {
    lifetime.signal.throwIfAborted();
    if (!token || token.expiresAt <= Date.now()) {
      token = await realtimeToken(lifetime.signal);
    }
    return token.accessToken;
  }

  const connection = new HubConnectionBuilder()
    .withUrl(getHubUrl(apiBase), { accessTokenFactory })
    .withAutomaticReconnect([0, 2000, 5000, 10000])
    .configureLogging(LogLevel.None)
    .build();

  function stop() {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    history?.abort();
    ready = false;
    token = undefined;
    connection.off("NewMessage");
    if (connection.state === HubConnectionState.Connected) {
      // Закрытие транспорта также удаляет соединение из группы при потере сети.
      void connection.send("LeaveEvent", eventId).catch(() => connection.stop());
    }
    void connection.stop();
  }

  function fail(reason: unknown) {
    if (lifetime.signal.aborted) return;
    stop();
    const message = chatError(reason, "Соединение с чатом прервано. Попробуйте подключиться снова.");
    const restricted = reason instanceof ChatAccessError || (reason instanceof Error && /do not have access to this event chat/.test(reason.message));
    listener.state({ status: restricted ? "restricted" : "error", message });
  }

  async function join() {
    if (lifetime.signal.aborted) return;
    const request = new AbortController();
    history?.abort();
    history = request;
    try {
      // Подписка до запроса истории исключает пропуск сообщений между двумя запросами.
      await connection.invoke("JoinEvent", eventId);
      if (request.signal.aborted) return;
      const messages = await loadHistory(eventId, await accessTokenFactory(), request.signal);
      if (request.signal.aborted) return;
      listener.receive(messages);
      ready = true;
      listener.state({ status: "connected" });
    } catch (reason) {
      if (!request.signal.aborted) fail(reason);
    }
  }

  connection.on("NewMessage", (value: unknown) => {
    if (lifetime.signal.aborted) return;
    try {
      const message = parseChatMessage(value);
      if (message.eventId === eventId) listener.receive([message]);
    } catch (reason) {
      fail(reason);
    }
  });

  connection.onreconnecting(() => {
    if (lifetime.signal.aborted) return;
    history?.abort();
    ready = false;
    token = undefined;
    listener.state({ status: "reconnecting" });
  });
  connection.onreconnected(join);
  connection.onclose(fail);
  void connection.start().then(join, fail);

  async function send(text: string) {
    const content = text.trim();
    if (!ready || sending) throw new ChatError("Дождитесь подключения или окончания отправки.");
    if (!content || utf8Length(content) > maxMessageBytes) throw new ChatError("Введите сообщение до 4096 байт.");
    // Повтор после потери подтверждения должен вернуть уже сохранённое сообщение.
    if (pending?.content !== content) pending = { content, id: crypto.randomUUID() };
    sending = true;
    try {
      const result = await connection.invoke<unknown>("SendMessage", eventId, content, pending.id);
      if (lifetime.signal.aborted) return;
      const message = parseChatMessage(result);
      if (message.eventId !== eventId || message.clientMessageId !== pending.id) {
        throw new ChatError("Не удалось подтвердить отправку сообщения.");
      }
      pending = undefined;
      listener.receive([message]);
    } catch (reason) {
      if (reason instanceof Error && /do not have access to this event chat|Core bearer token is required/.test(reason.message)) {
        fail(reason);
      }
      throw reason;
    } finally {
      sending = false;
    }
  }

  async function older(before: string, beforeId: string) {
    if (!ready || !history) throw new ChatError("Дождитесь подключения к чату.");
    const signal = history.signal;
    return loadHistory(eventId, await accessTokenFactory(), signal, before, beforeId);
  }

  return { stop, send, older };
}
