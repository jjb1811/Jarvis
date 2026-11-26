"""MetaTrader 5 connector — account, open positions, and recent deals.

Requires the official ``MetaTrader5`` Python package and a running MT5
terminal on **Windows**. On other platforms the connector reports as
disconnected with a clear error message.

Credentials / path are stored at ``~/.openjarvis/connectors/metatrader5.json``.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from openjarvis.connectors._stubs import BaseConnector, Document, SyncStatus
from openjarvis.core.config import DEFAULT_CONFIG_DIR
from openjarvis.core.registry import ConnectorRegistry

logger = logging.getLogger(__name__)

_DEFAULT_CONFIG_PATH = str(DEFAULT_CONFIG_DIR / "connectors" / "metatrader5.json")


def _try_import_mt5():
    try:
        import MetaTrader5 as mt5  # type: ignore

        return mt5
    except ImportError:
        return None


@ConnectorRegistry.register("metatrader5")
class MetaTrader5Connector(BaseConnector):
    """Sync trading context from a local MetaTrader 5 terminal."""

    connector_id = "metatrader5"
    display_name = "MetaTrader 5"
    auth_type = "local"

    def __init__(self, *, config_path: str = _DEFAULT_CONFIG_PATH) -> None:
        self._config_path = Path(config_path)
        self._status = SyncStatus()
        self._last_error: Optional[str] = None

    def _load_config(self) -> Dict[str, Any]:
        if not self._config_path.exists():
            return {}
        try:
            return json.loads(self._config_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _save_config(self, data: Dict[str, Any]) -> None:
        from openjarvis.security.file_utils import secure_write_json

        secure_write_json(self._config_path, data)

    def set_token(self, token: str) -> None:
        """Accept optional terminal path via the token field (UI path input)."""
        path = (token or "").strip()
        cfg = self._load_config()
        if path:
            cfg["terminal_path"] = path
        cfg["enabled"] = True
        self._save_config(cfg)
        # Validate by attempting initialize when MT5 is available.
        if not self.is_connected():
            err = self._last_error or (
                "MetaTrader5 package not installed or terminal not reachable. "
                "On Windows: pip install MetaTrader5 and open the MT5 terminal."
            )
            raise RuntimeError(err)

    def configure(self, **kwargs: Any) -> None:
        """Optional configure(path=...) used by some UI paths."""
        path = kwargs.get("path") or kwargs.get("terminal_path") or ""
        if path:
            self.set_token(str(path))
        else:
            self.set_token("")

    def _initialize(self):
        mt5 = _try_import_mt5()
        if mt5 is None:
            self._last_error = (
                "MetaTrader5 Python package is not installed. "
                "Install with: uv pip install MetaTrader5 (Windows only)."
            )
            return None

        cfg = self._load_config()
        terminal_path = cfg.get("terminal_path") or None
        kwargs = {}
        if terminal_path:
            kwargs["path"] = terminal_path

        ok = mt5.initialize(**kwargs) if kwargs else mt5.initialize()
        if not ok:
            err = mt5.last_error()
            self._last_error = f"MT5 initialize failed: {err}"
            return None
        self._last_error = None
        return mt5

    def is_connected(self) -> bool:
        cfg = self._load_config()
        if not cfg.get("enabled"):
            return False
        mt5 = self._initialize()
        if mt5 is None:
            return False
        try:
            info = mt5.account_info()
            return info is not None
        finally:
            try:
                mt5.shutdown()
            except Exception:
                pass

    def disconnect(self) -> None:
        if self._config_path.exists():
            self._config_path.unlink()
        mt5 = _try_import_mt5()
        if mt5 is not None:
            try:
                mt5.shutdown()
            except Exception:
                pass

    def sync(
        self, *, since: Optional[datetime] = None, cursor: Optional[str] = None
    ) -> Iterator[Document]:
        mt5 = self._initialize()
        if mt5 is None:
            self._status.state = "error"
            self._status.error = self._last_error
            return

        self._status.state = "syncing"
        count = 0
        now = datetime.now(timezone.utc)

        try:
            account = mt5.account_info()
            if account is not None:
                # account_info is a named tuple-like object
                fields = (
                    f"Login: {getattr(account, 'login', '')}\n"
                    f"Server: {getattr(account, 'server', '')}\n"
                    f"Name: {getattr(account, 'name', '')}\n"
                    f"Currency: {getattr(account, 'currency', '')}\n"
                    f"Balance: {getattr(account, 'balance', 0)}\n"
                    f"Equity: {getattr(account, 'equity', 0)}\n"
                    f"Margin: {getattr(account, 'margin', 0)}\n"
                    f"Free margin: {getattr(account, 'margin_free', 0)}\n"
                    f"Leverage: 1:{getattr(account, 'leverage', 0)}\n"
                    f"Profit: {getattr(account, 'profit', 0)}"
                )
                yield Document(
                    doc_id=f"mt5:account:{getattr(account, 'login', 'unknown')}",
                    source="metatrader5",
                    doc_type="account",
                    content=fields,
                    title=f"MT5 account {getattr(account, 'login', '')} "
                    f"({getattr(account, 'server', '')})",
                    timestamp=now,
                    metadata={
                        "login": getattr(account, "login", None),
                        "server": getattr(account, "server", None),
                    },
                )
                count += 1

            positions = mt5.positions_get()
            if positions:
                for pos in positions:
                    ticket = getattr(pos, "ticket", 0)
                    symbol = getattr(pos, "symbol", "")
                    side = "buy" if getattr(pos, "type", 0) == 0 else "sell"
                    volume = getattr(pos, "volume", 0)
                    price_open = getattr(pos, "price_open", 0)
                    price_current = getattr(pos, "price_current", 0)
                    profit = getattr(pos, "profit", 0)
                    sl = getattr(pos, "sl", 0)
                    tp = getattr(pos, "tp", 0)
                    content = (
                        f"Open {side} position on {symbol}.\n"
                        f"Volume: {volume}\n"
                        f"Open price: {price_open}\n"
                        f"Current price: {price_current}\n"
                        f"SL: {sl}  TP: {tp}\n"
                        f"Floating profit: {profit}\n"
                        f"Ticket: {ticket}"
                    )
                    yield Document(
                        doc_id=f"mt5:position:{ticket}",
                        source="metatrader5",
                        doc_type="position",
                        content=content,
                        title=f"MT5 {side.upper()} {symbol} ({volume})",
                        timestamp=now,
                        metadata={
                            "ticket": ticket,
                            "symbol": symbol,
                            "side": side,
                            "profit": profit,
                        },
                    )
                    count += 1

            # Recent deals (last 14 days or since)
            date_to = datetime.now()
            date_from = since.replace(tzinfo=None) if since else (
                date_to - timedelta(days=14)
            )
            deals = mt5.history_deals_get(date_from, date_to)
            if deals:
                # Cap to avoid huge history dumps
                for deal in list(deals)[-100:]:
                    ticket = getattr(deal, "ticket", 0)
                    symbol = getattr(deal, "symbol", "") or "(balance)"
                    volume = getattr(deal, "volume", 0)
                    price = getattr(deal, "price", 0)
                    profit = getattr(deal, "profit", 0)
                    entry = getattr(deal, "entry", 0)
                    deal_type = getattr(deal, "type", 0)
                    time_msc = getattr(deal, "time_msc", 0) or getattr(deal, "time", 0)
                    ts = now
                    if time_msc:
                        try:
                            # time is seconds; time_msc is ms
                            sec = time_msc / 1000.0 if time_msc > 10_000_000_000 else float(time_msc)
                            ts = datetime.fromtimestamp(sec, tz=timezone.utc)
                        except (OSError, OverflowError, ValueError):
                            pass
                    content = (
                        f"MT5 deal on {symbol}.\n"
                        f"Type: {deal_type} entry={entry}\n"
                        f"Volume: {volume} @ {price}\n"
                        f"Profit: {profit}\n"
                        f"Ticket: {ticket}"
                    )
                    yield Document(
                        doc_id=f"mt5:deal:{ticket}",
                        source="metatrader5",
                        doc_type="deal",
                        content=content,
                        title=f"MT5 deal {symbol} P/L {profit}",
                        timestamp=ts,
                        metadata={
                            "ticket": ticket,
                            "symbol": symbol,
                            "profit": profit,
                        },
                    )
                    count += 1
        finally:
            try:
                mt5.shutdown()
            except Exception:
                pass

        self._status.state = "idle"
        self._status.items_synced = count
        self._status.last_sync = datetime.now(timezone.utc)

    def sync_status(self) -> SyncStatus:
        return self._status
