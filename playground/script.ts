import { initDatabaseTools } from "./features/databaseTools";
import { initMessage } from "./features/message";
import { initTheme } from "./features/theme";
import { initUserCreation } from "./features/userCreation";
import { initUserSearch, runSearch } from "./features/userSearch";
import { initUserTable } from "./features/userTable";

initMessage(); // first so it shows errors of the others
initTheme();
initUserCreation();
initUserSearch();
initUserTable(runSearch);
initDatabaseTools();
