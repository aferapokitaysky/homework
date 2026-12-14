from datetime import datetime
from uuid import UUID


def incoming_event_wins(
    occurred_at: datetime,
    status: str,
    message_id: UUID,
    current_occurred_at: datetime,
    current_status: str,
    current_message_id: UUID,
) -> bool:
    if occurred_at != current_occurred_at:
        return occurred_at > current_occurred_at

    incoming_priority = status != "public"
    current_priority = current_status != "public"
    if incoming_priority != current_priority:
        return incoming_priority

    return message_id.int > current_message_id.int
