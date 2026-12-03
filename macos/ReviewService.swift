import Foundation

// This is the entire interface exposed by the app-private, on-demand Codex helper.
@objc protocol ReviewService {
    func perform(_ operation: String, context: String, withReply reply: @escaping (String?, String?) -> Void)
}

let mappingStandard = """
previousEdits records recent applied edits within this editor conversation. Use it to resolve follow-up requests;
the current notes are authoritative, including after undo. Always check the chart against the local tempo and beat phase, measured musical attacks, lyric cues and recurring patterns.
Correct drift while preserving intended syncopation, subdivisions, difficulty and vocal pickups. Align vertical chord
lines as a unit when they represent one accent. lines are [timeMs,noteIndices] for coincident starts/releases. Use action "line" with the index of a note starting on that line and
an absolute target ms to move every start and release on its original timestamp together. For a release reference set edge to "release". Use individual moves for flams
or split rows. Check both ends of held notes. Match sung entrances and phrase endings when supported by the supplied
audio or timed lyric cues. For a clearly missing held note, add can include end as a supported release timestamp. A strong offbeat can be exactly right. Leave uncertain passages intact.
"""
