--- Tool implementation for getting a list of open editors.

local schema = {
  description = "Get list of currently open files",
  inputSchema = {
    type = "object",
    additionalProperties = false,
    ["$schema"] = "http://json-schema.org/draft-07/schema#",
  },
}

---Helper to get buffer metadata
---@param bufnr number Buffer number
---@return table|nil Buffer info or nil if invalid
local function get_buffer_info(bufnr)
  local file_path = vim.api.nvim_buf_get_name(bufnr)
  if not file_path or file_path == "" then
    return nil
  end

  -- Skip special buffers
  if string.match(file_path, "^term://") or string.match(file_path, "^%[.*%]$") then
    return nil
  end

  local ok_label, label = pcall(vim.fn.fnamemodify, file_path, ":t")
  if not ok_label then
    label = file_path
  end

  local ok_lang, language_id = pcall(vim.api.nvim_buf_get_option, bufnr, "filetype")
  if not ok_lang or language_id == nil or language_id == "" then
    language_id = "plaintext"
  end

  local line_count = 0
  local ok_lines, lines_result = pcall(vim.api.nvim_buf_line_count, bufnr)
  if ok_lines then
    line_count = lines_result
  end

  local ok_modified, is_modified = pcall(vim.api.nvim_buf_get_option, bufnr, "modified")

  return {
    filePath = file_path,
    label = label,
    languageId = language_id,
    lineCount = line_count,
    isDirty = ok_modified and is_modified or false,
  }
end

---Handles the getOpenEditors tool invocation.
---Gets a list of currently open files across all windows and tabpages.
---@return table response MCP-compliant response with editor tabs data
local function handler(params)
  local tabs = {}
  local current_win = vim.api.nvim_get_current_win()
  local current_tabpage = vim.api.nvim_get_current_tabpage()

  -- Track which buffers we've seen (to add hidden buffers later)
  local seen_buffers = {}

  -- Get selection for active editor if available
  local active_selection = nil
  local selection_module_ok, selection_module = pcall(require, "claudecode.selection")
  if selection_module_ok then
    active_selection = selection_module.get_latest_selection()
  end

  -- Iterate through actual window/tabpage layout
  local tabpages = vim.api.nvim_list_tabpages()
  for tab_idx, tabpage in ipairs(tabpages) do
    local is_active_tabpage = (tabpage == current_tabpage)
    local windows = vim.api.nvim_tabpage_list_wins(tabpage)

    for win_idx, win in ipairs(windows) do
      local bufnr = vim.api.nvim_win_get_buf(win)
      local buf_info = get_buffer_info(bufnr)

      if buf_info then
        seen_buffers[bufnr] = true
        local is_active_window = (win == current_win)

        -- Get cursor position for this window
        local cursor = vim.api.nvim_win_get_cursor(win)

        local tab = {
          uri = "file://" .. buf_info.filePath,
          isActive = is_active_window,
          isPinned = false,
          isPreview = false,
          isDirty = buf_info.isDirty,
          label = buf_info.label,
          groupIndex = tab_idx - 1, -- 0-based tabpage index
          viewColumn = win_idx, -- 1-based window index within tabpage
          isGroupActive = is_active_tabpage,
          fileName = buf_info.filePath,
          languageId = buf_info.languageId,
          lineCount = buf_info.lineCount,
          isUntitled = false,
          -- Additional window context
          windowId = win,
          cursor = {
            line = cursor[1] - 1, -- 0-based for VS Code compatibility
            character = cursor[2],
          },
        }

        -- Add selection info for active editor
        if is_active_window and active_selection and active_selection.selection then
          tab.selection = {
            start = active_selection.selection.start,
            ["end"] = active_selection.selection["end"],
            isReversed = false,
          }
        end

        table.insert(tabs, tab)
      end
    end
  end

  -- Add hidden buffers (loaded but not displayed in any window)
  local all_buffers = vim.api.nvim_list_bufs()
  for _, bufnr in ipairs(all_buffers) do
    if not seen_buffers[bufnr] and vim.api.nvim_buf_is_loaded(bufnr) and vim.fn.buflisted(bufnr) == 1 then
      local buf_info = get_buffer_info(bufnr)
      if buf_info then
        local tab = {
          uri = "file://" .. buf_info.filePath,
          isActive = false,
          isPinned = false,
          isPreview = false,
          isDirty = buf_info.isDirty,
          label = buf_info.label,
          groupIndex = -1, -- Not displayed in any tabpage
          viewColumn = -1, -- Not displayed in any window
          isGroupActive = false,
          fileName = buf_info.filePath,
          languageId = buf_info.languageId,
          lineCount = buf_info.lineCount,
          isUntitled = false,
          isHidden = true, -- Custom field: buffer is loaded but not visible
        }
        table.insert(tabs, tab)
      end
    end
  end

  -- Return MCP-compliant format with JSON-stringified tabs array matching VS Code format
  return {
    content = {
      {
        type = "text",
        text = vim.json.encode({ tabs = tabs }, { indent = 2 }),
      },
    },
  }
end

return {
  name = "getOpenEditors",
  schema = schema,
  handler = handler,
}
