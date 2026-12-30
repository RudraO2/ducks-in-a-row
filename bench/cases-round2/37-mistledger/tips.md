Stockroom Bridge | Connections | Hosted inventory

# Setting up a Mistledger export

This page covers the standard workspace on Mistledger hosted API v3.2. Choose the corresponding connector from the source menu. The little drawing of a crate distinguishes it from the orders connector, which uses the same account name but reads a different set of records.

Select a destination folder before you try the connection. Bridge writes a small sample file and reads it back to make sure the account used for scheduled runs can see the folder. A successful test leaves a green dot beside the destination. Open the sample in a text editor if you need to check how accented letters will look.

### Custom polling

Users who supply their own scheduling routine should read the raw status response before the connector formats it. The server supplies wait_hint in milliseconds. Our built in scheduler already handles the conversion to its internal clock. A blank status panel immediately after you start a large export usually means the scheduler is waiting for permission to ask again.

### Looking for a job from an earlier shift

Use History and select the workspace in which the job was created. The service supplies a cursor at the bottom of each complete page when there are more results. If you are writing a custom history view, pass the cursor back exactly as received to fetch the next page. Changing the sort order starts a new search.

### Still missing a file?

Check the destination log for a rename operation. When two shops share a display name we add the location number to the second file. The original name is still visible in the job detail panel.

Stockroom Bridge support · Submit a ticket · Accessibility · Print article
