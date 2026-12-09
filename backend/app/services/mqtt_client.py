from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Callable

import paho.mqtt.client as mqtt

from app.core.config import Settings

logger = logging.getLogger("sjit.backend.mqtt")


def extract_bus_id_from_topic(topic: str, prefix: str = "sjit/fleet") -> str | None:
    """Extract `bus_id` from `<prefix>/<bus_id>/telemetry`, or return None."""
    clean_prefix = prefix.strip("/")
    prefix_parts = clean_prefix.split("/") if clean_prefix else []
    parts = topic.strip("/").split("/")
    if len(parts) != len(prefix_parts) + 2:
        return None
    if parts[: len(prefix_parts)] != prefix_parts:
        return None
    if parts[-1] != "telemetry":
        return None
    bus_id = parts[-2]
    return bus_id if bus_id else None


class MqttTelemetryClient:
    """
    Authenticated Paho MQTT v2 client subscribing to `<prefix>/+/telemetry` (QoS 1)
    and bridging incoming frames safely to an asyncio callback via
    `loop.call_soon_threadsafe`.
    """

    def __init__(
        self,
        settings: Settings,
        loop: asyncio.AbstractEventLoop,
        on_message: Callable[[str, bytes, datetime], None],
        client_id: str = "sjit-fleet-backend-ingest",
    ) -> None:
        self._settings = settings
        self._loop = loop
        self._on_message = on_message
        self._connected = False
        self._started = False

        self._client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=client_id,
            protocol=mqtt.MQTTv311,
        )
        self._client.username_pw_set(settings.mqtt_user, settings.mqtt_password)
        self._client.reconnect_delay_set(min_delay=1, max_delay=30)
        self._client.on_connect = self._handle_connect
        self._client.on_disconnect = self._handle_disconnect
        self._client.on_message = self._handle_message

    @property
    def is_connected(self) -> bool:
        return self._connected

    @property
    def subscription_topic(self) -> str:
        prefix = self._settings.mqtt_topic_prefix.strip("/")
        return f"{prefix}/+/telemetry"

    def _handle_connect(
        self,
        client: mqtt.Client,
        _userdata: object,
        _flags: mqtt.ConnectFlags,
        reason_code: mqtt.ReasonCode,
        _properties: mqtt.Properties | None,
    ) -> None:
        if reason_code == 0:
            self._connected = True
            client.subscribe(self.subscription_topic, qos=1)
            logger.info(
                "mqtt_connected broker=%s:%s topic=%s",
                self._settings.mqtt_host,
                self._settings.mqtt_port,
                self.subscription_topic,
            )
        else:
            self._connected = False
            logger.warning("mqtt_connect_rejected reason=%s", reason_code)

    def _handle_disconnect(
        self,
        _client: mqtt.Client,
        _userdata: object,
        _flags: mqtt.DisconnectFlags,
        reason_code: mqtt.ReasonCode,
        _properties: mqtt.Properties | None,
    ) -> None:
        self._connected = False
        logger.warning("mqtt_disconnected reason=%s", reason_code)

    def _handle_message(
        self,
        _client: mqtt.Client,
        _userdata: object,
        msg: mqtt.MQTTMessage,
    ) -> None:
        received_at = datetime.now(timezone.utc)
        payload = bytes(msg.payload)
        topic = msg.topic
        try:
            self._loop.call_soon_threadsafe(
                self._on_message, topic, payload, received_at
            )
        except RuntimeError:
            # Event loop already closed during shutdown
            pass

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        self._client.connect_async(
            self._settings.mqtt_host,
            self._settings.mqtt_port,
            keepalive=self._settings.mqtt_keepalive_s,
        )
        self._client.loop_start()

    def stop(self) -> None:
        if not self._started:
            return
        self._started = False
        self._connected = False
        try:
            self._client.disconnect()
        except Exception:
            pass
        self._client.loop_stop()
