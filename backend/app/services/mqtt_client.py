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
    with persistent sessions (`clean_session=False`), manual `PUBACK` (`manual_ack_set(True)`),
    connection-generation tracking to prevent acknowledging stale packet IDs, and
    thread-safe `loop.call_soon_threadsafe` handoff to the asyncio ingestion queue.
    """

    def __init__(
        self,
        settings: Settings,
        loop: asyncio.AbstractEventLoop,
        on_message: Callable[[str, bytes, datetime, int, int, int], None],
        client_id: str = "sjit-fleet-backend-ingest",
    ) -> None:
        self._settings = settings
        self._loop = loop
        self._on_message = on_message
        self._connected = False
        self._started = False
        self._generation = 0
        self._ack_sent = 0
        self._ack_skipped_stale = 0

        self._client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=client_id,
            clean_session=False,
            protocol=mqtt.MQTTv311,
        )
        self._client.manual_ack_set(True)
        self._client.username_pw_set(settings.mqtt_user, settings.mqtt_password)
        self._client.reconnect_delay_set(min_delay=1, max_delay=30)

        if settings.mqtt_tls_enabled:
            self._client.tls_set(ca_certs=settings.mqtt_ca_certs or None)

        self._client.on_connect = self._handle_connect
        self._client.on_disconnect = self._handle_disconnect
        self._client.on_message = self._handle_message

    @property
    def is_connected(self) -> bool:
        return self._connected

    @property
    def generation(self) -> int:
        return self._generation

    @property
    def ack_sent(self) -> int:
        return self._ack_sent

    @property
    def ack_skipped_stale(self) -> int:
        return self._ack_skipped_stale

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
            self._generation += 1
            self._connected = True
            client.subscribe(self.subscription_topic, qos=1)
            logger.info(
                "mqtt_connected broker=%s:%s topic=%s generation=%s",
                self._settings.mqtt_host,
                self._settings.mqtt_port,
                self.subscription_topic,
                self._generation,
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
        logger.warning(
            "mqtt_disconnected reason=%s generation=%s",
            reason_code,
            self._generation,
        )

    def _handle_message(
        self,
        _client: mqtt.Client,
        _userdata: object,
        msg: mqtt.MQTTMessage,
    ) -> None:
        received_at = datetime.now(timezone.utc)
        payload = bytes(msg.payload)
        topic = msg.topic
        mid = int(msg.mid)
        qos = int(msg.qos)
        gen = self._generation
        try:
            self._loop.call_soon_threadsafe(
                self._on_message, topic, payload, received_at, mid, qos, gen
            )
        except RuntimeError:
            pass

    def ack_message(self, mid: int, qos: int, generation: int) -> bool:
        """
        Acknowledge a QoS > 0 message ONLY if it belongs to the active
        connection generation and the client is currently connected.
        """
        if qos <= 0:
            return True
        if not self._connected or generation != self._generation:
            self._ack_skipped_stale += 1
            logger.debug(
                "mqtt_ack_skipped_stale mid=%s msg_gen=%s active_gen=%s connected=%s",
                mid,
                generation,
                self._generation,
                self._connected,
            )
            return False
        rc = self._client.ack(mid, qos)
        if rc == mqtt.MQTT_ERR_SUCCESS:
            self._ack_sent += 1
            return True
        logger.warning("mqtt_ack_failed mid=%s rc=%s", mid, rc)
        return False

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

    def request_reconnect(self) -> None:
        """
        Trigger an immediate MQTT reconnect so Mosquitto redelivers any
        unacknowledged QoS 1 messages after a transient DB outage or queue drop.
        Note: Paho's disconnect() disables auto-reconnect, so we call reconnect().
        """
        if not self._started or not self._connected:
            return
        logger.info("mqtt_reconnect_requested generation=%s", self._generation)
        try:
            self._client.reconnect()
        except Exception as exc:
            logger.warning("mqtt_reconnect_failed error=%s", exc)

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
