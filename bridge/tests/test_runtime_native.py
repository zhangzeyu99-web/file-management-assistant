"""Native paging failures must not lose valid work or acknowledge partial turns."""
from __future__ import annotations

import unittest
from unittest.mock import Mock

from bridge import BridgeError, NativeCodexBridge, coverage_flags, turn_evidence
from engine.runtime import Runtime


def turn(identity, started, completed, *, truncated=False):
    return {"id": identity, "status": "completed", "startedAt": started, "completedAt": completed,
            "items": [{"type": "agentMessage", "text": {"text": "完成结果", "truncated": truncated}}]}


def page(turns, cursor=None, order="newest_first"):
    return {"thread": {"id": "thread"}, "turns": turns,
            "page": {"order": order, "hasMore": bool(cursor), "nextCursor": cursor}}


class RuntimeNativeTests(unittest.TestCase):
    def setUp(self):
        self.runtime = Runtime.__new__(Runtime)
        self.runtime.progress = Mock()
        self.state = {"threads": {"thread": {"through": 100, "turns": {}}}}
        self.meta = {"id": "thread", "updatedAt": 300, "hostId": "host"}

    def paged_native(self, *responses):
        native = NativeCodexBridge.__new__(NativeCodexBridge)
        native.caller_thread_id = "caller"
        native.supports_history = native.supports_item_cursor = True
        native.rpc = Mock()
        native.rpc.request.side_effect = [
            response if isinstance(response, Exception) else {"structuredContent": response}
            for response in responses
        ]
        return native

    def test_active_and_archive_walk_independent_histories_beyond_recent_fifty(self):
        recent = [{"id": str(i), "hostId": "host", "updatedAt": 200} for i in range(50)]
        native = self.paged_native(
            {"threads": recent, "pinnedThreads": [{"id": "pin", "hostId": "host"}]},
            {"threads": recent, "nextCursor": "older"},
            {"threads": [{"id": "51", "hostId": "host"}], "nextCursor": None},
            {"threads": [{"id": "52", "hostId": "host"}], "nextCursor": "older"},
            {"threads": [{"id": "53", "hostId": "host"}], "nextCursor": None},
        )
        rows, warnings = self.runtime._list_threads(native)
        self.assertEqual(warnings, [])
        self.assertEqual({r["id"] for r in rows}, {str(i) for i in range(50)} | {"pin", "51", "52", "53"})
        args = [call.args[1]["arguments"] for call in native.rpc.request.call_args_list]
        self.assertEqual([a.get("archived") for a in args], [None, False, False, True, True])
        self.assertEqual([a.get("cursor") for a in args], [None, None, "older", None, "older"])

    def test_broken_active_history_stays_partial_and_keeps_other_sources(self):
        for response in ({"threads": [], "nextCursor": "same"}, {"threads": [], "hasMore": True},
                         BridgeError("native_timeout", "timeout")):
            with self.subTest(response=response):
                native = self.paged_native({"threads": []}, {"threads": [{"id": "active"}], "nextCursor": "same"},
                                           response, {"threads": [{"id": "archive"}], "nextCursor": None})
                rows, warnings = self.runtime._list_threads(native)
                self.assertEqual({r["id"] for r in rows}, {"active", "archive"})
                self.assertTrue(any("活跃" in warning for warning in warnings))

    def test_legacy_full_recent_page_still_warns(self):
        native = Mock(supports_history=False)
        native.list_threads.return_value = {"threads": [{"id": str(i)} for i in range(50)]}
        native.list_archived_threads.return_value = {"threads": []}
        rows, warnings = self.runtime._list_threads(native)
        self.assertEqual(len(rows), 50)
        self.assertTrue(any("上限" in warning for warning in warnings))

    def test_only_unseen_in_window_completed_turns_fetch_older_items(self):
        self.state["threads"]["thread"]["turns"]["saved"] = ["completed", 150]
        turns = [{**turn(identity, time, time), "nextItemCursor": identity}
                 for identity, time in [("future", 250), ("new", 190), ("saved", 150), ("old", 80)]]
        native = self.paged_native(page(turns, "earlier"),
            {"threadId": "thread", "turnId": "new", "items": [{"id": "middle"}], "nextItemCursor": "head"},
            {"threadId": "thread", "turnId": "new", "items": [{"id": "first"}], "nextItemCursor": None})
        result = self.runtime._read_new_turns(native, {**self.meta, "until": 200}, self.state)
        self.assertTrue(result["complete"])
        self.assertEqual([r["id"] for r in result["turns"]], ["new"])
        self.assertEqual([r.get("id") for r in result["turns"][0]["items"]], ["first", "middle", None])
        args = [call.args[1]["arguments"] for call in native.rpc.request.call_args_list]
        self.assertEqual([a.get("itemCursor") for a in args], [None, "new", "head"])
        self.assertTrue(all(a["hostId"] == "host" and not a["includeOutputs"] for a in args))

    def test_incomplete_item_pages_never_ack_tail_and_keep_sibling_turn(self):
        turns = [{**turn("partial", 210, 240), "nextItemCursor": "older"}, turn("good", 150, 190)]
        data = {"threadId": "thread", "turnId": "partial", "items": [{"id": "a"}]}
        for response in (data, {**data, "turnId": "other", "nextItemCursor": None},
                         {**data, "threadId": "other", "nextItemCursor": None},
                         {**data, "nextItemCursor": "older"}, {**data, "nextItemCursor": None, "truncated": True},
                         {**data, "nextItemCursor": None, "items": [{"text": {"truncated": True}}]},
                         BridgeError("native_timeout", "timeout")):
            with self.subTest(response=response):
                native = self.paged_native(page(turns), response)
                result = self.runtime._read_new_turns(native, self.meta, self.state)
                self.assertFalse(result["complete"])
                self.assertTrue(result["errors"])
                self.assertEqual([r["id"] for r in result["turns"]], ["good"])
                self.assertEqual([r["id"] for r in result["pending"]], ["partial"])

    def test_old_turn_access_denial_blocks_weekly_archive_without_retry_or_raw_error(self):
        tail = {**turn("restricted", 110, 130), "nextItemCursor": "older"}
        first = page([turn("good", 210, 230), tail])
        for failure in (
            {"content": [{"type": "text", "text": "Permission denied: PRIVATE, too large"}]},
            {"content": [{"type": "text", "text": "权限不足 PRIVATE"}]},
            {"structuredContent": {"error": {"code": "access_denied", "message": "PRIVATE"}}},
            {"structuredContent": {"statusCode": 403, "message": "PRIVATE"}},
        ):
            with self.subTest(failure=failure):
                native = self.paged_native()
                native.rpc.request.side_effect = [{"structuredContent": first}] + [{"isError": True, **failure}] * 3
                result = self.runtime._read_new_turns(native, {**self.meta, "until": 300},
                                                      self.state, defer_before=200)
                self.assertEqual(native.rpc.request.call_count, 2)
                self.assertFalse(result["complete"])
                self.assertEqual(result["error_codes"], ["native_call_failed"])
                self.assertEqual(result["deferred_turns"], {})
                self.assertEqual([t["id"] for t in result["pending"]], ["restricted"])
                self.assertEqual([t["id"] for t in result["turns"]], ["good"])
                self.assertNotIn("PRIVATE", str(result))

    def test_item_limits_shrink_on_same_cursor_and_restart_for_each_sibling(self):
        rows = [{**turn(key, 150, 190), "nextItemCursor": key} for key in ("a", "b", "c")]

        def part(key, item, cursor=None):
            return {"threadId": "thread", "turnId": key, "items": [{"id": item}], "nextItemCursor": cursor}

        def failed():
            return BridgeError("native_read_failed", "分段读取失败")

        native = self.paged_native(
            page(rows),
            failed(), part("a", "middle", "a2"), BridgeError("native_oversized", "过长"),
            part("a", "first"),
            failed(), failed(), failed(),
            part("c", "other"),
        )
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertFalse(result["complete"])
        self.assertEqual([t["id"] for t in result["turns"]], ["a", "c"])
        self.assertEqual([t["id"] for t in result["pending"]], ["b"])
        self.assertEqual([i.get("id") for i in result["turns"][0]["items"]], ["first", "middle", None])
        self.assertEqual([i.get("id") for i in result["turns"][1]["items"]], ["other", None])
        args = [call.args[1]["arguments"] for call in native.rpc.request.call_args_list[1:]]
        self.assertEqual([(a["itemCursor"], a["itemLimit"]) for a in args],
                         [("a", 100), ("a", 4), ("a2", 4), ("a2", 1),
                          ("b", 100), ("b", 4), ("b", 1), ("c", 100)])
        self.assertTrue(all(a["threadId"] == "thread" and a["hostId"] == "host"
                            and a["maxOutputCharsPerItem"] == 20000 and not a["includeOutputs"] for a in args))

    def test_compact_stubs_retry_same_page_before_consuming_any_messages(self):
        stub = {"type": "agentMessage", "id": "answer", "truncated": True, "preview": "clipped"}
        first = turn("a", 120, 130)
        tail = {**first, "nextItemCursor": "older"}
        part = {"threadId": "thread", "turnId": "a", "nextItemCursor": None}
        native = self.paged_native(page([{**first, "items": [stub]}]), page([tail]),
            {**part, "items": [{**stub, "type": "commandExecution"}]},
            {**part, "items": [{"type": "userMessage", "text": "原文"}]})
        got = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertTrue(got["complete"])
        self.assertEqual([i["type"] for i in got["turns"][0]["items"]], ["userMessage", "agentMessage"])
        args = [c.args[1]["arguments"] for c in native.rpc.request.call_args_list]
        self.assertEqual([(a.get("itemCursor"), a.get("itemLimit")) for a in args],
                         [(None, None), (None, 1), ("older", 100), ("older", 4)])

    def test_changed_head_or_unrecoverable_preview_blocks_acceptance(self):
        stub = {**turn("a", 120, 130), "items": [{"type": "agentMessage", "truncated": True, "preview": "x"}]}
        for retried in [stub, turn("b", 210, 240)]:
            native = self.paged_native(page([stub]), page([retried]))
            got = self.runtime._read_new_turns(native, self.meta, self.state)
            self.assertFalse(got["complete"])
            self.assertFalse(got["turns"])
            self.assertTrue(got["errors"])

    def test_command_preview_cutoff_does_not_discard_complete_conversation(self):
        tail = {**turn("answered", 210, 240), "nextItemCursor": "older"}
        command = {"type": "commandExecution", "commandTruncated": True, "command": "PRIVATE [truncated]"}
        native = self.paged_native(page([tail]), {
            "threadId": "thread", "turnId": "answered", "nextItemCursor": None,
            "items": [{"type": "userMessage", "text": "问题"}, command],
        })
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertTrue(result["complete"])
        archived, = result["turns"]
        self.assertTrue(coverage_flags(archived)["partial"])
        self.assertTrue(turn_evidence(archived, include_tool_results=True)["coverage"]["partial"])
        evidence = turn_evidence(archived)
        self.assertFalse(evidence["coverage"]["partial"])
        self.assertEqual([item["type"] for item in evidence["items"]], ["userMessage", "agentMessage"])
        self.assertNotIn("PRIVATE", str(evidence))

    def test_command_preview_exception_does_not_mask_other_truncation(self):
        for extra in ({"type": "agentMessage", "text": {"truncated": True}},
                      {"type": "userMessage", "text": "[truncated]"},
                      {"type": "commandExecution", "outputTruncated": True}):
            with self.subTest(extra=extra):
                row = turn("bad", 200, 220)
                row["items"].extend([{"type": "commandExecution", "commandTruncated": True}, extra])
                result = self.runtime._read_new_turns(self.paged_native(page([row])), self.meta, self.state)
                self.assertFalse(result["complete"])
                self.assertEqual(result["turns"], [])
                self.assertEqual(result["pending"][0]["id"], "bad")

    def test_flat_list_keeps_latest_metadata_and_marks_unavailable_sources(self):
        native = Mock()
        native.list_threads.return_value = {
            "pinnedThreads": [{"id": "same", "hostId": "host", "updatedAt": 300, "kind": "codex"}],
            "threads": [{"id": "chat", "kind": "chatgpt", "updatedAt": 400}],
            "unavailableHosts": ["offline"], "unavailableSources": ["remote"],
        }
        native.list_archived_threads.return_value = {
            "threads": [{"id": "same", "hostId": "host", "updatedAt": 100, "kind": "codex"}],
            "nextCursor": None,
        }
        rows, warnings = self.runtime._list_threads(native)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["updatedAt"], 300)
        self.assertEqual(len(warnings), 2)

    def test_archive_paging_failure_retains_recent_and_earlier_archive_rows(self):
        native = Mock()
        native.list_threads.return_value = {"pinnedThreads": [], "threads": [{"id": "recent", "updatedAt": 200}]}
        native.list_archived_threads.side_effect = [
            {"threads": [{"id": "archived", "updatedAt": 100}], "nextCursor": "a"},
            BridgeError("native_timeout", "读取超时"),
        ]
        rows, warnings = self.runtime._list_threads(native)
        self.assertEqual({row["id"] for row in rows}, {"recent", "archived"})
        self.assertTrue(warnings)

    def test_truncated_completed_turn_is_pending_and_never_selected(self):
        native = Mock()
        native.read_thread.return_value = page([turn("bad", 200, 220, truncated=True), turn("good", 120, 130)])
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertEqual([row["id"] for row in result["turns"]], ["good"])
        self.assertEqual([row["id"] for row in result["pending"]], ["bad"])
        self.assertFalse(result["complete"])

    def test_second_page_error_keeps_completed_first_page_for_individual_ack(self):
        native = Mock()
        native.read_thread.side_effect = [
            page([turn("good", 120, 130)], "next"),
            BridgeError("native_timeout", "读取超时"),
        ]
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertEqual([row["id"] for row in result["turns"]], ["good"])
        self.assertFalse(result["complete"])
        self.assertTrue(result["errors"])
        self.assertEqual(result["cursor"], "next")
        self.assertEqual(native.read_thread.call_count, 2)

    def test_large_page_retries_same_cursor_once_then_stays_on_single_turn_pages(self):
        native = self.paged_native(
            page([turn("first", 270, 290)], "near"),
            BridgeError("native_read_failed", "分页读取失败"),
            page([turn("second", 200, 220)], "far"),
            page([turn("third", 120, 130)]),
        )
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertTrue(result["complete"])
        self.assertEqual([t["id"] for t in result["turns"]], ["first", "second", "third"])
        args = [call.args[1]["arguments"] for call in native.rpc.request.call_args_list]
        self.assertEqual([(a.get("cursor"), a["turnLimit"]) for a in args],
                         [(None, 5), ("near", 5), ("near", 1), ("far", 1)])

    def test_failed_single_turn_retry_retains_partial_without_loop_or_reset(self):
        native = self.paged_native(page([turn("good", 130, 155)], "next"),
                                   BridgeError("native_oversized", "过长"),
                                   BridgeError("native_oversized", "单轮过长"),
                                   BridgeError("native_oversized", "仍过长"))
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertEqual(native.rpc.request.call_count, 4)
        self.assertFalse(result["complete"])
        self.assertEqual(result["error_codes"], ["native_oversized"])
        self.assertEqual(result["cursor"], "next")
        self.assertEqual([t["id"] for t in result["turns"]], ["good"])

    def test_single_item_fallback_uses_same_cursor_and_only_acknowledges_reassembled_turns(self):
        native = self.paged_native(page([turn("good", 230, 255)], "next"),
            BridgeError("native_read_failed", "多轮读取失败"), BridgeError("native_read_failed", "单轮读取失败"),
            page([{**turn("large", 150, 200), "nextItemCursor": "head"}]),
            {"threadId": "thread", "turnId": "large", "items": [{"id": "first"}], "nextItemCursor": None})
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertTrue(result["complete"])
        self.assertEqual(result["turns"][1]["items"][0]["id"], "first")
        args = [call.args[1]["arguments"] for call in native.rpc.request.call_args_list]
        self.assertEqual([(a["cursor"], a["turnLimit"], a.get("itemLimit")) for a in args[1:4]],
                         [("next", 5, None), ("next", 1, None), ("next", 1, 1)])
        self.assertEqual(args[-1]["itemCursor"], "head")
        self.assertTrue(all(a["maxOutputCharsPerItem"] == 20000 and not a["includeOutputs"] for a in args))

    def test_missing_cursor_with_more_pages_never_marks_complete(self):
        native = Mock()
        data = page([turn("good", 120, 130)])
        data["page"]["hasMore"] = True
        native.read_thread.return_value = data
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertFalse(result["complete"])
        self.assertTrue(result["errors"])

    def test_early_stop_requires_declared_newest_first_order(self):
        native = Mock()
        native.read_thread.side_effect = [
            page([turn("old", 10, 20)], "next", order="oldest_first"),
            page([turn("new", 120, 130)], order="oldest_first"),
        ]
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertEqual([row["id"] for row in result["turns"]], ["new"])
        self.assertTrue(result["complete"])
        self.assertEqual(native.read_thread.call_count, 2)

    def test_old_boundary_truncation_does_not_block_new_complete_material(self):
        native = Mock()
        native.read_thread.return_value = page([
            turn("late-completed", 90, 120),
            turn("old", 10, 20, truncated=True),
        ], "older-history")
        result = self.runtime._read_new_turns(native, self.meta, self.state)
        self.assertEqual([row["id"] for row in result["turns"]], ["late-completed"])
        self.assertTrue(result["complete"])
        self.assertEqual(native.read_thread.call_count, 1)


if __name__ == "__main__":
    unittest.main()
