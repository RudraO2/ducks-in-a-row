Code shelves / Mistledger / Inventory client / Tags

# Client 3.2 for the hosted inventory export API

These notes describe the client shipped with hosted API v3.2. The examples in this release use a standard workspace. For installations maintained on your own equipment see the local edition branch. We build the two clients from separate trees and the version numbers sometimes overlap.

## Changes in this tag

* The list command now gives a location alias beside the internal location number. The alias is the one in use at the time of the export. This helps when several stores have passed through the same building.
* Added an expiry column to the completed jobs view. The hosted file expires 24 hours after completion. The client takes the time directly from the service receipt and displays it in the time zone of your machine.
* Improved the wording of the busy message. The server limit is five active export jobs per standard workspace, counting queued and running jobs together. The message now includes the workspace name so that people with several terminals open can tell which queue is full.
* Fixed an alignment problem with very long stock codes in narrow terminal windows. Use the plain output switch to send the same data to a text file without column spacing.

## Packaging notes

The archive includes a small inventory from an imaginary umbrella shop. You can use it to exercise the table views without signing in. All the dates in the sample are relative to the day you unpack the archive.

Issues / Contributing / Read the upgrade guide

Maintained by the Mistledger inventory team. Please include your client tag and operating system when filing a display issue.
