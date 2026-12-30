"""Shared Orchestra runtime: one tool loop, memory, knowledge, tool choice and safety checks.

Nothing in this package names a shop, an agent or a tool of one product. The host
(the chat endpoint) passes in its own model call, tool executor and agent profiles,
so another product can reuse the same files with its own Orchestra.
"""
