export class UserState {
  constructor(state, env) {
    this.storage = state.storage;
  }

  async fetch(request) {
    if (request.method === "POST") {
      try {
        const data = await request.json();
        
        await this.storage.put("state", data);
        console.log('[user-state] saved');
        
        return new Response(JSON.stringify({ message: "State updated" }), { 
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      } catch (error) {
        console.error('[user-state] write failed');
        return new Response(JSON.stringify({ error: `Error saving data: ${error.message}` }), { 
          status: 500,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    try {
      const state = (await this.storage.get("state")) || {};
      console.log('[user-state] loaded');
      
      return new Response(JSON.stringify(state), {
        headers: { "Content-Type": "application/json" },
      });
    } catch (error) {
      console.error('[user-state] read failed');
      return new Response(JSON.stringify({ error: `Error retrieving data: ${error.message}` }), { 
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
}