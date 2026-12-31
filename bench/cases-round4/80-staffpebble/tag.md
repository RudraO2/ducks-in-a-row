Staffpebble / Desktop builds / Linux / Release 5.4
Source archive · Binary packages · Read the change history

# Notes for the stable Linux build

This release brings the rehearsal panel into the main score window. If your old window arrangement placed the transport on a screen you no longer have, choose Gather panels from the window menu after the first launch. Your open scores keep their positions.

## Playback changes

* Fixed a click at the end of a repeated passage containing a tied note. The sound now carries across the jump when the pitch and instrument match.
* Loop selection defaults to off on a fresh installation. Upgrades keep the saved preference.
* Added a plain text preview of the playback section. In the saved score lead_in is stored in bars. The preview shows the raw value so that a difference between two arrangements is easier to spot.
* The moving line now stays visible over passages written in small type for a supporting player.

## Paper output

We had several reports of a missing last stave when printing a short extract on narrow paper. The layout pass now measures the space below the last note before deciding where to put the footer. If you made an extra blank page to work around this issue you can take it out again.

Muting a part leaves all its notes on the printed page. To make a conductor's copy without a particular player, clear that player's box in the list beside the paper preview.

## Packaging

The sample duet in the archive includes a short passage in changing time for trying the new display. Open a copy in your music folder if you want to save your own markings.

Report a problem · Translation credits · All tags
