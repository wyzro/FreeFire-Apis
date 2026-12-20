import { FreeFireAPI } from '../src/index';
import { getErrorMessage } from '../src/types';

async function testSearch(): Promise<void> {
  const searchName = process.argv[2] || 'folaa';
  console.log(`Starting Search Test for '${searchName}'...`);

  const api = new FreeFireAPI();
  try {
    const searchResults = await api.searchAccount(searchName);
    if (searchResults && searchResults.length > 0) {
      console.log(`Found ${searchResults.length} players.`);
      console.log(`Top Result: ${searchResults[0].nickname} (UID: ${searchResults[0].accountid})`);
      searchResults.forEach((res, index) => {
        console.log(`[${index + 1}] ${res.nickname} - UID: ${res.accountid} - LVL: ${res.level}`);
      });
    } else {
      console.error('No players found.');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error('Search failed:', getErrorMessage(e));
    process.exitCode = 1;
  }
}

testSearch();
